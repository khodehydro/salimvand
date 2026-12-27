import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma.service';
import { productSearchAndWhere, productSearchOrWhere } from '../../common/search/prisma-search';
import { AnalyticsService } from '../analytics/analytics.service';
import { CampaignsService } from '../campaigns/campaigns.service';
import {
  applyFlashSaleDiscount,
  formatJalaliDate,
  parseStoreSlider,
  parseVehicleStoryLogos,
  parseSiteVerification,
  parseMiniAppSettings,
  parseGoogleTagSettings,
  parseStoreMerchantPolicies,
  DEFAULT_MERCHANT_POLICIES,
  extractValidGtin,
  vehicleSlug,
  vehicleMakeSlug,
  vehicleModelBareSlug,
  vehicleTrimHref,
  vehicleTrimSlug,
  expandVehicleYears,
  formatVehiclePartsHeading,
  formatVehicleSelectionLabel,
  getDefaultIranianVehicleSpec,
  normalizeVehicleKey,
  scoreEssentialSparePart,
  scoreProductMatch,
  tokenizeSearchQuery,
  type ProductSearchFields,
  toAsciiDigits,
  DEFAULT_MINI_APP_SETTINGS,
} from '@salimvand/shared';

type PublicProduct = {
  id: string;
  code: string;
  slug: string;
  name: string;
  description: string | null;
  specs: unknown;
  partNumber: string | null;
  aparatVideoId: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  status: string;
  availabilityOverride: string | null;
  priceDisplay: string;
  category: { id?: string; name: string; slug: string };
  images: Array<{ path: string; alt: string | null; isPrimary: boolean }>;
  inventoryItems: Array<{
    quantity: number;
    minStock: number | null;
    salePrice: bigint;
    priceUpdatedAt?: Date | null;
    barcode?: string | null;
    brandId?: string | null;
    brand?: { id?: string; name: string } | null;
  }>;
  compatibilities: Array<{
    modelId?: string;
    trimId?: string | null;
    model: { name: string; make: { name: string } };
    trim: { name: string } | null;
  }>;
  createdAt?: Date;
  [key: string]: unknown;
};

type DbVehicleTrim = { id: string; name: string };
type DbVehicleModel = {
  id: string;
  name: string;
  productionFrom: number | null;
  productionTo: number | null;
  trims: DbVehicleTrim[];
};
type DbVehicleMake = {
  id: string;
  name: string;
  models: DbVehicleModel[];
};
type CompatLink = {
  productId: string;
  modelId: string;
  trimId: string | null;
};

/**
 * Upper bound on token-search candidates pulled at once. The token AND
 * filter already narrows the set hard; this only guards pathological
 * one-letter queries on very large catalogs. Ranking slices pages in
 * memory, so relevance order is kept across pages.
 */
const PRODUCT_SEARCH_CANDIDATE_LIMIT = 2000;

/** The searchable fields of a public catalog row, for the shared scorer. */
function publicProductSearchFields(product: PublicProduct): ProductSearchFields {
  return {
    name: product.name,
    code: product.code,
    partNumber: product.partNumber,
    description: product.description,
    categoryName: product.category?.name,
    brandNames: product.inventoryItems.map((item) => item.brand?.name),
    barcodes: product.inventoryItems.map((item) => item.barcode),
    vehicleNames: product.compatibilities.flatMap((compat) => [
      `${compat.model.make.name} ${compat.model.name}`,
      compat.trim?.name,
    ]),
    keywords: Array.isArray(product.seoKeywords) ? (product.seoKeywords as string[]) : [],
  };
}

/** Best matches first; creation order (newest first) breaks ties. */
function rankPublicProducts(products: PublicProduct[], tokens: string[]): PublicProduct[] {
  return products
    .map((product) => ({ product, score: scoreProductMatch(tokens, publicProductSearchFields(product)) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const aTime = a.product.createdAt ? new Date(a.product.createdAt).getTime() : 0;
      const bTime = b.product.createdAt ? new Date(b.product.createdAt).getTime() : 0;
      if (bTime !== aTime) return bTime - aTime;
      return a.product.id < b.product.id ? 1 : -1;
    })
    .map((entry) => entry.product);
}

export type VehicleExplorerQuery = {
  makeId?: string;
  make?: string;
  modelId?: string;
  model?: string;
  trimId?: string;
  trim?: string;
  year?: string | number;
  q?: string;
  categorySlug?: string;
  brandId?: string;
  inStock?: boolean;
  page?: number;
  pageSize?: number;
  popularLimit?: number;
};

const PUBLIC_PRODUCT_SELECT = {
  id: true,
  code: true,
  slug: true,
  name: true,
  description: true,
  specs: true,
  partNumber: true,
  aparatVideoId: true,
  seoTitle: true,
  seoDescription: true,
  status: true,
  availabilityOverride: true,
  priceDisplay: true,
  createdAt: true,
  category: { select: { id: true, name: true, slug: true } },
  images: { orderBy: { sort: 'asc' as const }, select: { path: true, alt: true, isPrimary: true } },
  inventoryItems: {
    where: { isActive: true },
    select: {
      quantity: true,
      minStock: true,
      salePrice: true,
      priceUpdatedAt: true,
      barcode: true,
      brandId: true,
      brand: { select: { id: true, name: true } },
    },
  },
  compatibilities: {
    select: {
      modelId: true,
      trimId: true,
      model: { select: { name: true, make: { select: { name: true } } } },
      trim: { select: { name: true } },
    },
  },
};

@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly analytics?: AnalyticsService,
    @Optional() private readonly campaigns?: CampaignsService,
  ) {}

  private buildFlashSaleBadge(
    productId: string,
    basePrice: string | null,
    flashMap: Awaited<ReturnType<CampaignsService['getActiveFlashSaleMap']>>,
  ) {
    const entry = flashMap.get(productId);
    if (!entry) return undefined;
    const calc = basePrice
      ? applyFlashSaleDiscount(BigInt(basePrice), entry.discountPercent)
      : null;
    return {
      campaignId: entry.campaignId,
      campaignTitle: entry.campaignTitle,
      endsAt: entry.endsAt,
      discountPercent: calc?.discountPercent ?? entry.discountPercent,
      originalPrice: basePrice,
      salePrice: calc && calc.finalPriceRial > 0n ? String(calc.finalPriceRial) : null,
    };
  }

  private cachedFlashMap: { expiresAt: number; map: Awaited<ReturnType<CampaignsService['getActiveFlashSaleMap']>> } | null = null;

  private async getFlashSaleMapSafe() {
    if (!this.campaigns) return new Map();
    const now = Date.now();
    if (this.cachedFlashMap && this.cachedFlashMap.expiresAt > now) return this.cachedFlashMap.map;
    const map = await this.campaigns.getActiveFlashSaleMap();
    this.cachedFlashMap = { expiresAt: now + 10_000, map };
    return map;
  }

  private serializePublicProduct(
    product: PublicProduct,
    showPrices: boolean,
    flashMap?: Awaited<ReturnType<CampaignsService['getActiveFlashSaleMap']>>,
  ) {
    const brandMap = new Map<string, { id?: string; name: string; inStock: boolean }>();
    for (const item of product.inventoryItems) {
      if (!item.brand?.name) continue;
      const existing = brandMap.get(item.brand.name);
      if (!existing) {
        brandMap.set(item.brand.name, {
          ...(item.brand.id ? { id: item.brand.id } : {}),
          name: item.brand.name,
          inStock: item.quantity > 0,
        });
      } else if (item.quantity > 0) {
        existing.inStock = true;
      }
    }
    const brands = Array.from(brandMap.values());
    const price = this.publicPrice(product, showPrices);
    const resolvedFlashMap = flashMap ?? this.cachedFlashMap?.map;
    const flashSale = resolvedFlashMap ? this.buildFlashSaleBadge(product.id, price, resolvedFlashMap) : undefined;
    return {
      id: product.id,
      code: product.code,
      slug: product.slug,
      name: product.name,
      description: product.description,
      specs: product.specs,
      partNumber: product.partNumber,
      aparatVideoId: product.aparatVideoId,
      seoTitle: product.seoTitle,
      seoDescription: product.seoDescription,
      status: product.status,
      category: { name: product.category.name, slug: product.category.slug },
      compatibilities: product.compatibilities.map((c) => ({
        model: { name: c.model.name, make: { name: c.model.make.name } },
        trim: c.trim ? { name: c.trim.name } : null,
      })),
      images: product.images.map((image) => ({
        ...image,
        thumbnailPath: image.path.endsWith('/large.webp')
          ? image.path.replace(/\/large\.webp$/, '/small.webp')
          : image.path,
      })),
      availability: this.availability(product.inventoryItems, product.availabilityOverride),
      price,
      flashSale,
      priceUpdatedAtJalali: this.publicPriceDate(product, showPrices),
      brands,
      gtin: this.publicGtin(product) ?? undefined,
    };
  }

  /** Extract a genuinely valid GS1 GTIN (8/12/13/14 digits with valid Mod-10 check digit)
   * from active inventory lines for Google Product structured data, without exposing
   * internal store barcodes. */
  private publicGtin(product: PublicProduct): string | null {
    for (const item of product.inventoryItems) {
      if (item.quantity <= 0) continue;
      const valid = extractValidGtin(item.barcode);
      if (valid) return valid.value;
    }
    for (const item of product.inventoryItems) {
      const valid = extractValidGtin(item.barcode);
      if (valid) return valid.value;
    }
    return null;
  }

  async listPublicProducts(query: {
    q?: string;
    categoryId?: string;
    categorySlug?: string;
    vehicleModelId?: string;
    /** Multi-model filter (mobile vehicle story logos): products compatible
     * with ANY of these models match. Unioned with vehicleModelId. */
    vehicleModelIds?: string[];
    vehicleTrimId?: string;
    brandId?: string;
    slug?: string;
    inStock?: boolean;
    page?: number;
    pageSize?: number;
  }) {
    // Order-independent token search: every query token must hit somewhere
    // in the product fields, so «سقف سمند دستگیره» finds exactly what
    // «دستگیره سقف سمند» finds. Candidates are re-ranked by the shared
    // scorer below instead of relying on database creation order.
    const tokens = tokenizeSearchQuery(query.q ?? '');
    const searching = tokens.length > 0;
    const vehicleModelIds = [
      ...new Set(
        [query.vehicleModelId, ...(query.vehicleModelIds ?? [])].filter(
          (id): id is string => Boolean(id),
        ),
      ),
    ];
    const baseWhere = {
      status: 'active',
      deletedAt: null,
      ...(query.slug ? { slug: query.slug } : {}),
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.categorySlug ? { category: { slug: query.categorySlug } } : {}),
      ...(vehicleModelIds.length || query.vehicleTrimId
        ? {
            compatibilities: {
              some: {
                ...(vehicleModelIds.length === 1
                  ? { modelId: vehicleModelIds[0] }
                  : vehicleModelIds.length > 1
                    ? { modelId: { in: vehicleModelIds } }
                    : {}),
                ...(query.vehicleTrimId ? { trimId: query.vehicleTrimId } : {}),
              },
            },
          }
        : {}),
      ...(query.inStock || query.brandId
        ? {
            inventoryItems: {
              some: {
                ...(query.inStock ? { quantity: { gt: 0 } } : {}),
                ...(query.brandId ? { brandId: query.brandId } : {}),
                isActive: true,
              },
            },
          }
        : {}),
    };
    const where = {
      ...baseWhere,
      ...(searching ? { AND: productSearchAndWhere(tokens) } : {}),
    };
    // Site analytics: a non-empty q is a catalog search — record the term
    // (fire-and-forget; an analytics hiccup must never break the listing).
    const searchTerm = query.q?.trim();
    if (searchTerm)
      void this.analytics?.record({ kind: 'search', path: '/catalog', term: searchTerm });
    const page = Math.max(1, query.page ?? 1);
    const pageSize = Math.min(50, Math.max(1, query.pageSize ?? 24));
    // A query of pure punctuation has no tokens — say so plainly instead of
    // silently listing the whole catalog.
    if (query.q?.trim() && !searching) {
      return { ok: true, data: [], meta: { page, pageSize, total: 0, totalPages: 0 } };
    }
    // Site-wide master switch (settings › نمایش قیمت در سایت): when off, prices
    // stay internal unless a single product opts in with priceDisplay='show'.
    const [showPrices, flashMap] = await Promise.all([this.showPrices(), this.getFlashSaleMapSafe()]);
    // Internal-only fields (createdAt/seoKeywords below) feed ranking and
    // the search scorer; the public mapping never exposes them. The
    // explicit Prisma.ProductSelect annotation keeps orderBy literals
    // ('asc') contextually typed once the select leaves the findMany call.
    const productSelect: Prisma.ProductSelect = {
      id: true,
      code: true,
      slug: true,
      name: true,
      description: true,
      specs: true,
      partNumber: true,
      createdAt: true,
      seoKeywords: true,
      aparatVideoId: true,
      seoTitle: true,
      seoDescription: true,
      status: true,
      availabilityOverride: true,
      priceDisplay: true,
      category: { select: { name: true, slug: true } },
      images: { orderBy: { sort: 'asc' }, select: { path: true, alt: true, isPrimary: true } },
      inventoryItems: {
        where: { isActive: true },
        select: {
          quantity: true,
          minStock: true,
          salePrice: true,
          priceUpdatedAt: true,
          barcode: true,
          brand: { select: { name: true } },
        },
      },
      compatibilities: {
        select: {
          model: { select: { name: true, make: { select: { name: true } } } },
          trim: { select: { name: true } },
        },
      },
    };
    const [products, total] = await Promise.all([
      this.prisma.product.findMany({
        where: where as never,
        // A deterministic tie-breaker keeps offset pages stable when products
        // share a creation timestamp (imports and bulk registration).
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        // Token searches pull every candidate so relevance ranking can span
        // pages; plain listings keep cheap database-side pagination. The
        // `as number` widening stops Prisma's generic inference from
        // locking `take` to the literal candidate limit.
        ...(searching
          ? { take: PRODUCT_SEARCH_CANDIDATE_LIMIT as number }
          : { skip: (page - 1) * pageSize, take: pageSize }),
        select: productSelect,
      }),
      this.prisma.product.count({ where: where as never }),
    ]);
    const fetched = products as unknown as PublicProduct[];
    let ranked = searching ? rankPublicProducts(fetched, tokens) : fetched;
    let effectiveTotal = total;
    // No literal hit for the whole token set (e.g. a one-letter typo in one
    // word): widen to ANY-token candidates and let the scorer's token rules
    // (synonyms, fuzzy matching) decide. Only fires on an empty strict
    // result, so the normal path keeps its precision and speed.
    if (searching && total === 0 && tokens.length > 1) {
      const broader = await this.prisma.product.findMany({
        where: { ...baseWhere, OR: productSearchOrWhere(tokens) } as never,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: PRODUCT_SEARCH_CANDIDATE_LIMIT,
        select: productSelect,
      });
      ranked = rankPublicProducts(broader as unknown as PublicProduct[], tokens);
      effectiveTotal = ranked.length;
    }
    const publicProducts = searching
      ? ranked.slice((page - 1) * pageSize, page * pageSize)
      : ranked;
    return {
      ok: true,
      data: publicProducts.map((product) => {
        const price = this.publicPrice(product, showPrices);
        const flashSale = this.buildFlashSaleBadge(product.id, price, flashMap);
        return {
          id: product.id,
          code: product.code,
          slug: product.slug,
          name: product.name,
          description: product.description,
          specs: product.specs,
          partNumber: product.partNumber,
          aparatVideoId: product.aparatVideoId,
          seoTitle: product.seoTitle,
          seoDescription: product.seoDescription,
          status: product.status,
          category: product.category,
          compatibilities: product.compatibilities,
          images: product.images.map((image) => ({
            ...image,
            thumbnailPath: image.path.endsWith('/large.webp')
              ? image.path.replace(/\/large\.webp$/, '/small.webp')
              : image.path,
          })),
          availability: this.availability(product.inventoryItems, product.availabilityOverride),
          price,
          flashSale,
          // Shamsi date of when the displayed price took effect — the badge that
          // tells customers (and the operator) the number is current.
          priceUpdatedAtJalali: this.publicPriceDate(product, showPrices),
          brands: product.inventoryItems
            .filter((item) => item.brand)
            .map((item) => ({
              name: item.brand!.name,
              inStock: item.quantity > 0,
            })),
          gtin: this.publicGtin(product) ?? undefined,
        };
      }),
      meta: { page, pageSize, total: effectiveTotal, totalPages: Math.ceil(effectiveTotal / pageSize) },
    };
  }

  async getPublicProduct(slug: string) {
    const result = await this.listPublicProducts({ slug, page: 1, pageSize: 1 });
    const product = result.data[0];
    if (!product) throw new NotFoundException('محصول پیدا نشد');
    // Site analytics: every product-page render counts as one product view.
    const productId = (product as { id?: string }).id;
    if (productId)
      void this.analytics?.record({
        kind: 'product',
        path: `/product/${encodeURIComponent(slug)}`,
        productId,
      });
    return { ok: true, data: product };
  }

  /** Cheapest active brand price, exposed only when this product's price is
   * visible under the current site-wide setting. `null` keeps the storefront
   * on its «استعلام قیمت» default. */
  private publicPrice(product: PublicProduct, showPrices: boolean): string | null {
    const visible = showPrices ? product.priceDisplay !== 'hide' : product.priceDisplay === 'show';
    if (!visible || product.inventoryItems.length === 0) return null;
    const min = product.inventoryItems.reduce(
      (lowest, item) => (item.salePrice < lowest ? item.salePrice : lowest),
      product.inventoryItems[0].salePrice,
    );
    return min.toString();
  }

  /** Shamsi date stamp of the cheapest active brand price — only meaningful
   * while the price itself is visible. `null` when no price change has been
   * recorded since the price-history feature was deployed. */
  private publicPriceDate(product: PublicProduct, showPrices: boolean): string | null {
    const visible = showPrices ? product.priceDisplay !== 'hide' : product.priceDisplay === 'show';
    if (!visible || product.inventoryItems.length === 0) return null;
    const cheapest = product.inventoryItems.reduce(
      (lowest, item) => (lowest.salePrice < item.salePrice ? lowest : item),
      product.inventoryItems[0],
    );
    return cheapest.priceUpdatedAt ? formatJalaliDate(cheapest.priceUpdatedAt) : null;
  }

  /** Reads the site-wide price display switch (store.pricing.showPrices). */
  private async showPrices(): Promise<boolean> {
    const rows = await this.prisma.setting.findMany({
      where: { key: { in: ['store.pricing'] } },
      select: { value: true },
    });
    const value = rows[0]?.value as { showPrices?: unknown } | undefined;
    return value?.showPrices === true;
  }

  private availability(
    items: Array<{ quantity: number; minStock?: number | null }>,
    override: string | null,
  ) {
    if (override === 'coming_soon' || override === 'discontinued') return override;
    if (
      items.some(
        (item) => item.quantity > 0 && item.minStock != null && item.quantity <= item.minStock,
      )
    )
      return 'low_stock';
    return items.some((item) => item.quantity > 0) ? 'in_stock' : 'out_of_stock';
  }

  /** Resolves vehicle make/model/trim/family/year selection from IDs, slugs,
   * names, or natural Persian search queries (e.g. `پژو ۲۰۶ تیپ ۵` or `پراید`). */
  private resolveVehicleSelection(
    makes: DbVehicleMake[],
    query: VehicleExplorerQuery,
  ) {
    let cleanQ = String(query.q ?? '').trim();
    const normMakeInput = normalizeVehicleKey(query.make);
    const normModelInput = normalizeVehicleKey(query.model);
    const normTrimInput = normalizeVehicleKey(query.trim);
    const rawTrimId = query.trimId?.trim() || '';
    const rawModelId = query.modelId?.trim() || '';
    const rawMakeId = query.makeId?.trim() || '';

    const allModelEntries = makes.flatMap((make) =>
      make.models.map((model) => ({ make, model })),
    );
    const allTrimEntries = allModelEntries.flatMap((entry) =>
      entry.model.trims.map((trim) => ({ make: entry.make, model: entry.model, trim })),
    );

    let selectedMake: DbVehicleMake | null = null;
    let selectedModel: DbVehicleModel | null = null;
    let selectedTrim: DbVehicleTrim | null = null;
    let selectedVirtualTrimName: string | null = null;
    let familyModels: DbVehicleModel[] = [];
    let familyLabel: string | null = null;
    let isFamilyMatch = false;

    // 1. Explicit IDs first
    if (rawTrimId) {
      if (rawTrimId.startsWith('virtual:')) {
        const parts = rawTrimId.split(':');
        const modelIdFromVirtual = parts[1] ?? '';
        const trimNameFromVirtual = parts.slice(2).join(':').trim();
        const found = allModelEntries.find((e) => e.model.id === modelIdFromVirtual);
        if (found) {
          selectedMake = found.make;
          selectedModel = found.model;
          selectedVirtualTrimName = trimNameFromVirtual || null;
          const dbTrim = found.model.trims.find(
            (t) => normalizeVehicleKey(t.name) === normalizeVehicleKey(trimNameFromVirtual),
          );
          if (dbTrim) {
            selectedTrim = dbTrim;
            selectedVirtualTrimName = null;
          }
        }
      } else {
        const found = allTrimEntries.find((e) => e.trim.id === rawTrimId);
        if (found) {
          selectedMake = found.make;
          selectedModel = found.model;
          selectedTrim = found.trim;
        }
      }
    }

    if (!selectedModel && rawModelId) {
      const found = allModelEntries.find((e) => e.model.id === rawModelId);
      if (found) {
        selectedMake = found.make;
        selectedModel = found.model;
      }
    }

    if (!selectedMake && rawMakeId) {
      selectedMake = makes.find((m) => m.id === rawMakeId) ?? null;
    }

    // 2. Explicit make slug/name
    if (!selectedMake && normMakeInput) {
      selectedMake =
        makes.find(
          (m) =>
            normalizeVehicleKey(m.name) === normMakeInput ||
            normalizeVehicleKey(vehicleMakeSlug(m.name)) === normMakeInput,
        ) ?? null;
    }

    // 3. Explicit model slug/name (supports full slug, bare slug, and family slug like «پراید»)
    if (!selectedModel && normModelInput) {
      const candidates = selectedMake
        ? selectedMake.models.map((m) => ({ make: selectedMake!, model: m }))
        : allModelEntries;
      const exact = candidates.find(({ make, model }) => {
        const fullSlug = normalizeVehicleKey(vehicleSlug(make.name, model.name));
        const bareSlug = normalizeVehicleKey(vehicleModelBareSlug(model.name));
        const modelName = normalizeVehicleKey(model.name);
        return (
          fullSlug === normModelInput ||
          bareSlug === normModelInput ||
          modelName === normModelInput ||
          normalizeVehicleKey(`${make.name} ${model.name}`) === normModelInput
        );
      });
      if (exact) {
        selectedMake = exact.make;
        selectedModel = exact.model;
      } else {
        // Prefix / family match (e.g. `پراید` matching `پراید ۱۱۱`, `پراید ۱۳۱`, etc.)
        const family = candidates.filter(({ make, model }) => {
          const mKey = normalizeVehicleKey(model.name);
          const fullSlug = normalizeVehicleKey(vehicleSlug(make.name, model.name));
          const bareSlug = normalizeVehicleKey(vehicleModelBareSlug(model.name));
          return (
            mKey.startsWith(`${normModelInput} `) ||
            fullSlug.startsWith(`${normModelInput} `) ||
            bareSlug.startsWith(`${normModelInput} `)
          );
        });
        if (family.length > 0) {
          isFamilyMatch = true;
          familyLabel = String(query.model ?? '').trim().replace(/-/g, ' ');
          selectedMake = selectedMake ?? family[0].make;
          familyModels = family.map((f) => f.model);
          const directModel = family.find(
            (f) => normalizeVehicleKey(f.model.name) === normModelInput,
          );
          selectedModel = directModel?.model ?? family[0].model;
        }
      }
    }

    // 4. Explicit trim slug/name (supports full trim slug `ایران-خودرو-پژو-۲۰۶-تیپ-۵`, bare `پژو-۲۰۶-تیپ-۵`, or `تیپ ۵`)
    if (!selectedTrim && !selectedVirtualTrimName && normTrimInput) {
      // 4a. Try matching an exact DB trim slug or name
      const trimPool = selectedModel
        ? selectedModel.trims.map((trim) => ({ make: selectedMake!, model: selectedModel!, trim }))
        : allTrimEntries;
      const exactDbTrim = trimPool.find(({ make, model, trim }) => {
        const fullTrimSlug = normalizeVehicleKey(vehicleTrimSlug(make.name, model.name, trim.name));
        const bareTrimSlug = normalizeVehicleKey(vehicleTrimSlug('', model.name, trim.name).replace(/^-/, ''));
        const trimKey = normalizeVehicleKey(trim.name);
        return (
          fullTrimSlug === normTrimInput ||
          bareTrimSlug === normTrimInput ||
          trimKey === normTrimInput
        );
      });

      if (exactDbTrim) {
        selectedMake = exactDbTrim.make;
        selectedModel = exactDbTrim.model;
        selectedTrim = exactDbTrim.trim;
      } else {
        // 4b. Try matching virtual/default Iranian trims embedded in the slug (e.g. `ایران-خودرو-پژو-۲۰۶-تیپ-۵` or `تیپ-۵`)
        const candidates = selectedModel
          ? [{ make: selectedMake!, model: selectedModel }]
          : selectedMake
            ? selectedMake.models.map((m) => ({ make: selectedMake!, model: m }))
            : allModelEntries;
        let matchedVirtual = false;
        for (const entry of candidates) {
          const fallback = getDefaultIranianVehicleSpec(entry.make.name, entry.model.name);
          if (!fallback) continue;
          for (const trimName of fallback.trims) {
            const fullTrimSlug = normalizeVehicleKey(
              vehicleTrimSlug(entry.make.name, entry.model.name, trimName),
            );
            const bareTrimSlug = normalizeVehicleKey(
              vehicleTrimSlug('', entry.model.name, trimName).replace(/^-/, ''),
            );
            const trimKey = normalizeVehicleKey(trimName);
            if (
              fullTrimSlug === normTrimInput ||
              bareTrimSlug === normTrimInput ||
              (selectedModel && trimKey === normTrimInput)
            ) {
              selectedMake = entry.make;
              selectedModel = entry.model;
              const dbTrim = entry.model.trims.find(
                (t) => normalizeVehicleKey(t.name) === normalizeVehicleKey(trimName),
              );
              if (dbTrim) {
                selectedTrim = dbTrim;
              } else {
                selectedVirtualTrimName = trimName;
              }
              matchedVirtual = true;
              break;
            }
          }
          if (matchedVirtual) break;
        }
        // 4c. If model is already selected and user passed an arbitrary trim label
        if (!matchedVirtual && selectedModel && query.trim?.trim()) {
          selectedVirtualTrimName = query.trim.trim().replace(/-/g, ' ');
        }
      }
    }

    // 5. Smart free-text query parsing when no explicit model/trim was given (e.g. `پژو ۲۰۶ تیپ ۵` or `پراید`)
    if (!selectedModel && !selectedTrim && !selectedVirtualTrimName && cleanQ) {
      const normQ = normalizeVehicleKey(cleanQ);
      // 5a. Try matching model + trim in free-text query
      let matchedFreeVehicle = false;
      const sortedModels = [...allModelEntries].sort(
        (a, b) => b.model.name.length - a.model.name.length,
      );
      for (const entry of sortedModels) {
        const modelKey = normalizeVehicleKey(entry.model.name);
        const fullKey = normalizeVehicleKey(`${entry.make.name} ${entry.model.name}`);
        const modelInQ =
          normQ === modelKey ||
          normQ.startsWith(`${modelKey} `) ||
          normQ === fullKey ||
          normQ.startsWith(`${fullKey} `);

        if (!modelInQ) continue;

        selectedMake = entry.make;
        selectedModel = entry.model;
        const remainder = normQ
          .replace(fullKey, '')
          .replace(modelKey, '')
          .trim();
        matchedFreeVehicle = true;

        if (remainder) {
          const dbTrim = entry.model.trims.find((t) => {
            const tk = normalizeVehicleKey(t.name);
            return remainder === tk || remainder.startsWith(`${tk} `) || remainder.startsWith(tk);
          });
          if (dbTrim) {
            selectedTrim = dbTrim;
            const tk = normalizeVehicleKey(dbTrim.name);
            cleanQ = remainder.slice(tk.length).trim();
          } else {
            const fallback = getDefaultIranianVehicleSpec(entry.make.name, entry.model.name);
            const matchedFallbackTrim = fallback?.trims.find((t) => {
              const tk = normalizeVehicleKey(t);
              return remainder === tk || remainder.startsWith(`${tk} `) || remainder.startsWith(tk);
            });
            if (matchedFallbackTrim) {
              selectedVirtualTrimName = matchedFallbackTrim;
              const tk = normalizeVehicleKey(matchedFallbackTrim);
              cleanQ = remainder.slice(tk.length).trim();
            } else if (remainder.length <= 2) {
              cleanQ = '';
            }
          }
        } else {
          cleanQ = '';
        }
        break;
      }

      // 5b. Try matching model family (e.g. `پراید` when DB has `پراید ۱۱۱` / `پراید ۱۳۱`)
      if (!matchedFreeVehicle) {
        const family = sortedModels.filter((e) => {
          const mk = normalizeVehicleKey(e.model.name);
          return mk === normQ || mk.startsWith(`${normQ} `);
        });
        if (family.length > 0) {
          isFamilyMatch = true;
          familyLabel = cleanQ.trim();
          selectedMake = family[0].make;
          familyModels = family.map((f) => f.model);
          const direct = family.find((f) => normalizeVehicleKey(f.model.name) === normQ);
          selectedModel = direct?.model ?? family[0].model;
          cleanQ = '';
        }
      }
    } else if (selectedModel && cleanQ) {
      // Strip vehicle name/trim if user typed it alongside other filters
      const normQ = normalizeVehicleKey(cleanQ);
      const modelKey = normalizeVehicleKey(selectedModel.name);
      const trimKey = normalizeVehicleKey(selectedTrim?.name ?? selectedVirtualTrimName ?? '');
      if (normQ === modelKey || (trimKey && (normQ === trimKey || normQ === `${modelKey} ${trimKey}`))) {
        cleanQ = '';
      }
    }

    const selectedTrimName = selectedTrim?.name ?? selectedVirtualTrimName ?? null;
    const rawYear = toAsciiDigits(String(query.year ?? '')).trim();
    const parsedYear = /^\d{4}$/.test(rawYear) ? Number(rawYear) : null;
    const selectedYear =
      parsedYear && parsedYear >= 1350 && parsedYear <= 1420 ? parsedYear : null;

    // Collect all DB model IDs included in the resolved vehicle scope
    const matchedModelIds = new Set<string>();
    if (isFamilyMatch && familyModels.length > 0) {
      for (const m of familyModels) matchedModelIds.add(m.id);
    } else if (selectedModel) {
      matchedModelIds.add(selectedModel.id);
    } else if (selectedMake) {
      for (const m of selectedMake.models) matchedModelIds.add(m.id);
    }

    return {
      selectedMake,
      selectedModel,
      selectedTrim,
      selectedTrimName,
      selectedVirtualTrimName,
      isFamilyMatch,
      familyModels,
      familyLabel,
      selectedYear,
      matchedModelIds,
      remainingQ: cleanQ,
    };
  }

  /** Smart Vehicle Explorer API for «لوازم یدکی هر خودرو» and dedicated
   * make / model / trim / year SEO pages. Never exposes internal inventory
   * fields (purchasePrice, quantity, minStock, barcode, shelf). */
  async vehicleExplorer(query: VehicleExplorerQuery = {}) {
    await this.getFlashSaleMapSafe();
    const [makesRaw, categories, brands, showPrices, compatRows] = await Promise.all([
      this.prisma.vehicleMake.findMany({
        orderBy: { name: 'asc' },
        select: {
          id: true,
          name: true,
          models: {
            orderBy: { name: 'asc' },
            select: {
              id: true,
              name: true,
              productionFrom: true,
              productionTo: true,
              trims: {
                orderBy: { name: 'asc' },
                select: { id: true, name: true },
              },
            },
          },
        },
      }),
      this.prisma.category.findMany({
        where: { isActive: true },
        orderBy: { sort: 'asc' },
        select: { id: true, name: true, slug: true, parentId: true },
      }),
      this.prisma.brand.findMany({
        where: { isActive: true },
        orderBy: { name: 'asc' },
        select: { id: true, name: true },
      }),
      this.showPrices(),
      this.prisma.productVehicleCompat
        ? this.prisma.productVehicleCompat.findMany({
            where: { product: { status: 'active', deletedAt: null } },
            select: { productId: true, modelId: true, trimId: true },
          })
        : Promise.resolve([] as CompatLink[]),
    ]);

    const makes = makesRaw as DbVehicleMake[];
    const allCompats = compatRows as CompatLink[];

    // Build fast compat lookup maps
    const modelProductIds = new Map<string, Set<string>>();
    const trimProductIds = new Map<string, Set<string>>();
    const compatByProduct = new Map<string, CompatLink[]>();
    for (const c of allCompats) {
      if (!modelProductIds.has(c.modelId)) modelProductIds.set(c.modelId, new Set());
      modelProductIds.get(c.modelId)!.add(c.productId);
      if (c.trimId) {
        if (!trimProductIds.has(c.trimId)) trimProductIds.set(c.trimId, new Set());
        trimProductIds.get(c.trimId)!.add(c.productId);
      }
      if (!compatByProduct.has(c.productId)) compatByProduct.set(c.productId, []);
      compatByProduct.get(c.productId)!.push(c);
    }

    const resolved = this.resolveVehicleSelection(makes, query);
    const {
      selectedMake,
      selectedModel,
      selectedTrim,
      selectedTrimName,
      selectedVirtualTrimName,
      isFamilyMatch,
      familyModels,
      familyLabel,
      selectedYear,
      matchedModelIds,
      remainingQ,
    } = resolved;

    const hasVehicleScope = matchedModelIds.size > 0;
    const selectedModelIdsArr = Array.from(matchedModelIds);

    // Compute product IDs matching the vehicle + optional trim (`trimId = selectedTrim OR trimId IS NULL`)
    let vehicleProductIdSet: Set<string> | null = null;
    const exactTrimProductIds = new Set<string>();
    const explicitModelOnlyIds = new Set<string>();

    if (hasVehicleScope) {
      vehicleProductIdSet = new Set<string>();
      const selectedTrimKey = normalizeVehicleKey(selectedTrimName);
      for (const c of allCompats) {
        if (!matchedModelIds.has(c.modelId)) continue;
        if (selectedTrim) {
          if (c.trimId === selectedTrim.id) {
            vehicleProductIdSet.add(c.productId);
            exactTrimProductIds.add(c.productId);
          } else if (c.trimId === null) {
            vehicleProductIdSet.add(c.productId);
            explicitModelOnlyIds.add(c.productId);
          }
        } else if (selectedVirtualTrimName) {
          // Virtual trim (not yet in DB VehicleTrim rows): include all model-compatible products
          // and flag any product whose compat trim name matches or product text mentions the trim.
          vehicleProductIdSet.add(c.productId);
          if (c.trimId === null) explicitModelOnlyIds.add(c.productId);
        } else {
          vehicleProductIdSet.add(c.productId);
          if (c.trimId === null) explicitModelOnlyIds.add(c.productId);
        }
      }
      void selectedTrimKey;
    }

    // Fetch active candidate products in scope (or all active products when no vehicle chosen)
    const productWhere = {
      status: 'active',
      deletedAt: null,
      ...(vehicleProductIdSet ? { id: { in: Array.from(vehicleProductIdSet) } } : {}),
    };

    const rawCandidateProducts = (await this.prisma.product.findMany({
      where: productWhere as never,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 400,
      select: PUBLIC_PRODUCT_SELECT,
    })) as unknown as PublicProduct[];

    // Annotate trim match for each candidate product
    const selectedTrimNorm = normalizeVehicleKey(selectedTrimName);
    const candidateProducts = rawCandidateProducts.map((product) => {
      let trimMatch: 'exact_trim' | 'all_trims' | null = null;
      if (selectedTrim) {
        trimMatch = exactTrimProductIds.has(product.id) ? 'exact_trim' : 'all_trims';
      } else if (selectedVirtualTrimName) {
        const textNorm = normalizeVehicleKey(`${product.name} ${JSON.stringify(product.specs ?? '')}`);
        const hasCompatTrimName = product.compatibilities.some(
          (c) => c.trim && normalizeVehicleKey(c.trim.name) === selectedTrimNorm,
        );
        trimMatch = hasCompatTrimName || (selectedTrimNorm && textNorm.includes(selectedTrimNorm))
          ? 'exact_trim'
          : 'all_trims';
      }
      return { product, trimMatch };
    });

    // Gather real store sales (non-voided InvoiceItem) and storefront views (PageVisit) for best-seller ranking
    const candidateIds = candidateProducts.map((c) => c.product.id);
    const salesByProduct = new Map<string, number>();
    const viewsByProduct = new Map<string, number>();

    if (candidateIds.length > 0) {
      if (this.prisma.invoiceItem?.findMany) {
        try {
          const invoiceItems = (await this.prisma.invoiceItem.findMany({
            where: {
              invoice: { status: 'issued' },
              inventoryItem: { productId: { in: candidateIds } },
            } as never,
            select: {
              quantity: true,
              inventoryItem: { select: { productId: true } },
            } as never,
          })) as unknown as Array<{ quantity: number; inventoryItem: { productId: string } }>;
          for (const item of invoiceItems) {
            const pid = item.inventoryItem?.productId;
            if (pid) salesByProduct.set(pid, (salesByProduct.get(pid) ?? 0) + (item.quantity ?? 0));
          }
        } catch {
          // Graceful fallback if sales aggregation is unavailable
        }
      }
      if (this.prisma.pageVisit?.findMany) {
        try {
          const visits = (await this.prisma.pageVisit.findMany({
            where: { kind: 'product', productId: { in: candidateIds } } as never,
            select: { productId: true } as never,
          })) as unknown as Array<{ productId: string | null }>;
          for (const v of visits) {
            if (v.productId) viewsByProduct.set(v.productId, (viewsByProduct.get(v.productId) ?? 0) + 1);
          }
        } catch {
          // Graceful fallback if analytics visits are unavailable
        }
      }
    }

    // Category and brand counts scoped strictly to the selected vehicle (before category/brand/q filter)
    const categoryCountsMap = new Map<string, number>();
    const brandCountsMap = new Map<string, { id: string; name: string; count: number }>();
    for (const { product } of candidateProducts) {
      if (product.category?.slug) {
        categoryCountsMap.set(
          product.category.slug,
          (categoryCountsMap.get(product.category.slug) ?? 0) + 1,
        );
      }
      const seenBrands = new Set<string>();
      for (const inv of product.inventoryItems) {
        if (!inv.brand?.name || seenBrands.has(inv.brand.name)) continue;
        seenBrands.add(inv.brand.name);
        const existing = brandCountsMap.get(inv.brand.name);
        if (existing) {
          existing.count += 1;
        } else {
          brandCountsMap.set(inv.brand.name, {
            id: inv.brand.id ?? inv.brandId ?? inv.brand.name,
            name: inv.brand.name,
            count: 1,
          });
        }
      }
    }

    // Build «قطعات پرمصرف و پرفروش این خودرو» (popularAndBestSellers)
    const popularLimit = Math.min(16, Math.max(1, query.popularLimit ?? 8));
    const rankedForPopular = candidateProducts
      .map(({ product, trimMatch }) => {
        const salesCount = salesByProduct.get(product.id) ?? 0;
        const viewCount = viewsByProduct.get(product.id) ?? 0;
        const availability = this.availability(product.inventoryItems, product.availabilityOverride);
        const inStock = availability === 'in_stock' || availability === 'low_stock';
        const brandCount = new Set(
          product.inventoryItems.map((i) => i.brand?.name).filter(Boolean),
        ).size;
        const essential = scoreEssentialSparePart(product.name, product.category?.name);

        const rankScore =
          (inStock ? 24 : 0) +
          Math.min(45, salesCount * 12) +
          Math.min(20, viewCount * 4) +
          essential.score +
          (brandCount > 1 ? 5 : 0) +
          (trimMatch === 'exact_trim' ? 25 : 0);

        const isBestSeller = salesCount >= 1;
        const isHighConsumption = essential.score >= 22;
        const reason: 'best_seller' | 'popular' | 'high_consumption' | 'recommended' =
          salesCount >= 2 || (salesCount >= 1 && viewCount >= 2)
            ? 'best_seller'
            : viewCount >= 3
              ? 'popular'
              : isHighConsumption
                ? 'high_consumption'
                : 'recommended';
        const reasonLabel =
          reason === 'best_seller'
            ? 'پرفروش فروشگاه'
            : reason === 'popular'
              ? 'پربازدید مشتریان'
              : reason === 'high_consumption'
                ? 'قطعه پرمصرف'
                : 'پیشنهاد این خودرو';

        return {
          rankScore,
          salesCount,
          viewCount,
          isBestSeller,
          isHighConsumption,
          reason,
          reasonLabel,
          trimMatch,
          serialized: this.serializePublicProduct(product, showPrices),
        };
      })
      .sort((a, b) => b.rankScore - a.rankScore || a.serialized.name.localeCompare(b.serialized.name, 'fa'))
      .slice(0, popularLimit)
      .map((item) => ({
        ...item.serialized,
        trimMatch: item.trimMatch,
        isBestSeller: item.isBestSeller,
        isHighConsumption: item.isHighConsumption,
        salesCount: item.salesCount,
        viewCount: item.viewCount,
        reason: item.reason,
        reasonLabel: item.reasonLabel,
      }));

    // Apply active storefront filters (category, brand, inStock, q) to produce the main product grid
    const categorySlugFilter = query.categorySlug?.trim() || '';
    const brandIdFilter = query.brandId?.trim() || '';
    const qNorm = normalizeVehicleKey(remainingQ);
    const qRaw = remainingQ.trim().toLowerCase();

    const filtered = candidateProducts.filter(({ product, trimMatch }) => {
      void trimMatch;
      if (categorySlugFilter && product.category?.slug !== categorySlugFilter) return false;
      if (brandIdFilter) {
        const hasBrand = product.inventoryItems.some(
          (inv) =>
            inv.brand?.id === brandIdFilter ||
            inv.brandId === brandIdFilter ||
            inv.brand?.name === brandIdFilter,
        );
        if (!hasBrand) return false;
      }
      if (query.inStock) {
        const avail = this.availability(product.inventoryItems, product.availabilityOverride);
        if (avail !== 'in_stock' && avail !== 'low_stock') return false;
      }
      if (qRaw) {
        const haystack = normalizeVehicleKey(
          `${product.name} ${product.partNumber ?? ''} ${product.description ?? ''} ${product.category?.name ?? ''} ${product.inventoryItems.map((i) => i.brand?.name ?? '').join(' ')}`,
        );
        if (!haystack.includes(qNorm) && !String(product.partNumber ?? '').toLowerCase().includes(qRaw)) {
          return false;
        }
      }
      return true;
    });

    // Sort exact trim matches before model-wide parts when a trim is selected
    if (selectedTrimName) {
      filtered.sort((a, b) => {
        if (a.trimMatch === 'exact_trim' && b.trimMatch !== 'exact_trim') return -1;
        if (b.trimMatch === 'exact_trim' && a.trimMatch !== 'exact_trim') return 1;
        return 0;
      });
    }

    const page = Math.max(1, query.page ?? 1);
    const pageSize = Math.min(48, Math.max(1, query.pageSize ?? 24));
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const pagedProducts = filtered
      .slice((page - 1) * pageSize, page * pageSize)
      .map(({ product, trimMatch }) => ({
        ...this.serializePublicProduct(product, showPrices),
        trimMatch,
      }));

    // Build full vehicle tree with live product counts + smart fallback Iranian trims & Jalali years
    const tree = makes.map((make) => {
      let makeProductCount = 0;
      const models = make.models.map((model) => {
        const dbCount = modelProductIds.get(model.id)?.size ?? 0;
        // Also aggregate family count when this model is the root of sub-models like `پراید` -> `پراید ۱۱۱`
        const modelKey = normalizeVehicleKey(model.name);
        const familySubIds = make.models
          .filter((other) => {
            if (other.id === model.id) return true;
            const otherKey = normalizeVehicleKey(other.name);
            return otherKey.startsWith(`${modelKey} `);
          })
          .map((other) => other.id);
        const aggregatedCount =
          familySubIds.length > 1
            ? new Set(familySubIds.flatMap((id) => Array.from(modelProductIds.get(id) ?? []))).size
            : dbCount;

        makeProductCount += dbCount;
        const defaultSpec = getDefaultIranianVehicleSpec(make.name, model.name);
        const productionFrom = model.productionFrom ?? defaultSpec?.productionFrom ?? null;
        const productionTo = model.productionTo ?? defaultSpec?.productionTo ?? null;
        const years = expandVehicleYears({
          productionFrom,
          productionTo,
          makeName: make.name,
          modelName: model.name,
        });

        // Merge real DB trims (always first & authoritative) with fallback Iranian trims when sparse
        const seenTrimKeys = new Set<string>();
        const mergedTrims: Array<{
          id: string;
          name: string;
          slug: string;
          href: string;
          productCount: number;
          isVirtual: boolean;
        }> = [];

        for (const trim of model.trims) {
          const tKey = normalizeVehicleKey(trim.name);
          seenTrimKeys.add(tKey);
          const trimHref = vehicleTrimHref(make.name, model.name, trim.name);
          mergedTrims.push({
            id: trim.id,
            name: trim.name,
            slug: vehicleTrimSlug(make.name, model.name, trim.name),
            href: trimHref,
            productCount: trimProductIds.get(trim.id)?.size ?? 0,
            isVirtual: false,
          });
        }

        if (defaultSpec?.trims) {
          for (const fallbackTrimName of defaultSpec.trims) {
            const tKey = normalizeVehicleKey(fallbackTrimName);
            if (seenTrimKeys.has(tKey)) continue;
            seenTrimKeys.add(tKey);
            const fullTrimSlug = vehicleTrimSlug(make.name, model.name, fallbackTrimName);
            const trimHref = vehicleTrimHref(make.name, model.name, fallbackTrimName);
            mergedTrims.push({
              id: `virtual:${model.id}:${fallbackTrimName}`,
              name: fallbackTrimName,
              slug: fullTrimSlug,
              href: trimHref,
              productCount: aggregatedCount,
              isVirtual: true,
            });
          }
        }

        return {
          id: model.id,
          name: model.name,
          slug: vehicleSlug(make.name, model.name),
          bareSlug: vehicleModelBareSlug(model.name),
          href: `/vehicle/${encodeURIComponent(vehicleSlug(make.name, model.name))}`,
          productionFrom,
          productionTo,
          years,
          productCount: aggregatedCount,
          trims: mergedTrims,
        };
      });

      return {
        id: make.id,
        name: make.name,
        slug: vehicleMakeSlug(make.name),
        href: `/vehicle/${encodeURIComponent(vehicleMakeSlug(make.name))}`,
        productCount: makeProductCount,
        models,
      };
    });

    // Enrich scoped categories & brands with counts
    const typedCategories = categories as Array<{
      id: string;
      name: string;
      slug: string;
      parentId: string | null;
    }>;
    const scopedCategories = typedCategories
      .map((cat) => ({
        id: cat.id,
        name: cat.name,
        slug: cat.slug,
        productCount: categoryCountsMap.get(cat.slug) ?? 0,
      }))
      .filter((cat) => !hasVehicleScope || cat.productCount > 0 || cat.slug === categorySlugFilter);

    const scopedBrands = Array.from(brandCountsMap.values()).sort(
      (a, b) => b.count - a.count || a.name.localeCompare(b.name, 'fa'),
    );

    // Build sibling trims for quick switching on the same model
    const selectedTreeModel = selectedModel
      ? tree.flatMap((mk) => mk.models).find((m) => m.id === selectedModel.id) ?? null
      : null;
    const siblingTrims = selectedTreeModel
      ? selectedTreeModel.trims.map((t) => ({
          ...t,
          isSelected:
            (selectedTrim && t.id === selectedTrim.id) ||
            (selectedTrimName && normalizeVehicleKey(t.name) === normalizeVehicleKey(selectedTrimName)),
        }))
      : [];

    // Production-year match info
    const productionFrom = selectedTreeModel?.productionFrom ?? null;
    const productionTo = selectedTreeModel?.productionTo ?? null;
    const yearInProductionRange =
      selectedYear !== null && (productionFrom !== null || productionTo !== null)
        ? (productionFrom === null || selectedYear >= productionFrom) &&
          (productionTo === null || selectedYear <= productionTo)
        : null;

    const selectionMakeName = selectedMake?.name ?? null;
    const selectionModelName = isFamilyMatch && familyLabel ? familyLabel : selectedModel?.name ?? null;
    const label = formatVehicleSelectionLabel({
      makeName: selectionMakeName,
      modelName: selectionModelName,
      trimName: selectedTrimName,
      year: selectedYear,
    });
    const heading = formatVehiclePartsHeading({
      makeName: selectionMakeName,
      modelName: selectionModelName,
      trimName: selectedTrimName,
      year: selectedYear,
    });

    const canonicalHref = selectedModel
      ? selectedTrimName
        ? vehicleTrimHref(selectedMake?.name ?? '', selectedModel.name, selectedTrimName)
        : `/vehicle/${encodeURIComponent(vehicleSlug(selectedMake?.name ?? '', selectedModel.name))}`
      : selectedMake
        ? `/vehicle/${encodeURIComponent(vehicleMakeSlug(selectedMake.name))}`
        : '/vehicles';

    // Helpful alternatives when the current filtered result is empty
    const suggestionsWhenEmpty = {
      sameMakeModels: selectedMake
        ? (tree
            .find((mk) => mk.id === selectedMake.id)
            ?.models.filter((m) => m.id !== selectedModel?.id && !matchedModelIds.has(m.id))
            .sort((a, b) => b.productCount - a.productCount || a.name.localeCompare(b.name, 'fa'))
            .slice(0, 6) ?? [])
        : [],
      popularVehicles: tree
        .flatMap((mk) =>
          mk.models.map((m) => ({
            makeName: mk.name,
            modelName: m.name,
            slug: m.slug,
            href: m.href,
            productCount: m.productCount,
          })),
        )
        .sort((a, b) => b.productCount - a.productCount || a.modelName.localeCompare(b.modelName, 'fa'))
        .slice(0, 8),
    };

    return {
      ok: true,
      data: {
        selection: {
          make: selectedMake
            ? { id: selectedMake.id, name: selectedMake.name, slug: vehicleMakeSlug(selectedMake.name) }
            : null,
          model: selectedModel
            ? {
                id: selectedModel.id,
                name: selectedModel.name,
                slug: vehicleSlug(selectedMake?.name ?? '', selectedModel.name),
                bareSlug: vehicleModelBareSlug(selectedModel.name),
              }
            : null,
          trim: selectedTrimName
            ? {
                id: selectedTrim?.id ?? `virtual:${selectedModel?.id ?? ''}:${selectedTrimName}`,
                name: selectedTrimName,
                slug: selectedModel
                  ? vehicleTrimSlug(selectedMake?.name ?? '', selectedModel.name, selectedTrimName)
                  : vehicleSlug('', selectedTrimName),
                isVirtual: !selectedTrim,
              }
            : null,
          year: selectedYear,
          productionFrom,
          productionTo,
          yearInProductionRange,
          isFamilyMatch,
          familyModels: familyModels.map((m) => ({
            id: m.id,
            name: m.name,
            slug: vehicleSlug(selectedMake?.name ?? '', m.name),
          })),
          label,
          heading,
          href: canonicalHref,
          hasVehicleScope,
        },
        tree,
        categories: scopedCategories,
        brands: scopedBrands,
        siblingTrims,
        popularAndBestSellers: rankedForPopular,
        products: pagedProducts,
        suggestionsWhenEmpty,
      },
      meta: {
        page,
        pageSize,
        total,
        totalPages,
      },
    };
  }

  /** Combined SEO landing page: /category/:categorySlug/:vehicleSlug (e.g. /category/لنت-ترمز/پژو-۲۰۶). */
  async getCategoryVehiclePage(query: {
    categorySlug: string;
    vehicleSlug: string;
    page?: number;
    pageSize?: number;
  }) {
    await this.getFlashSaleMapSafe();
    const decodedCat = decodeURIComponent(query.categorySlug);
    const decodedVeh = decodeURIComponent(query.vehicleSlug);
    const [categories, makes, pricingSetting] = await Promise.all([
      this.prisma.category.findMany({ where: { isActive: true } }),
      this.prisma.vehicleMake.findMany({
        include: { models: { include: { trims: true } } },
      }),
      this.prisma.setting.findUnique({ where: { key: 'store.pricing' } }),
    ]);
    const category = categories.find(
      (c) => c.slug === decodedCat || c.slug === query.categorySlug || c.id === decodedCat,
    );
    if (!category) throw new NotFoundException('دسته‌بندی یافت نشد');

    let matchedVehicle: { makeName: string; modelId: string; modelName: string; vehicleSlug: string; vehicleHref: string } | null = null;
    for (const make of makes) {
      for (const model of make.models) {
        const bare = vehicleModelBareSlug(model.name);
        const full = vehicleSlug(make.name, model.name);
        const fullHyphen = full.replace(/\s+/g, '-');
        if (
          decodedVeh === bare ||
          decodedVeh === full ||
          decodedVeh === fullHyphen ||
          query.vehicleSlug === bare ||
          query.vehicleSlug === full
        ) {
          matchedVehicle = {
            makeName: make.name,
            modelId: model.id,
            modelName: model.name,
            vehicleSlug: bare,
            vehicleHref: `/vehicle/${encodeURIComponent(bare)}`,
          };
          break;
        }
      }
      if (matchedVehicle) break;
    }
    if (!matchedVehicle) throw new NotFoundException('خودرو یافت نشد');

    const showPrices =
      (pricingSetting?.value as { showPrices?: boolean } | null)?.showPrices === true;

    const products = await this.prisma.product.findMany({
      where: {
        status: 'active',
        deletedAt: null,
        categoryId: category.id,
        compatibilities: { some: { modelId: matchedVehicle.modelId } },
      },
      include: {
        category: true,
        images: { orderBy: { sort: 'asc' } },
        compatibilities: { include: { model: { include: { make: true } }, trim: true } },
        inventoryItems: { where: { isActive: true }, include: { brand: true } },
      },
      orderBy: { updatedAt: 'desc' },
    });

    // Sibling vehicles that ALSO have products in this category
    const siblingProds = await this.prisma.product.findMany({
      where: { status: 'active', deletedAt: null, categoryId: category.id },
      select: {
        compatibilities: {
          select: { model: { select: { id: true, name: true, make: { select: { name: true } } } } },
        },
      },
    });
    const siblingVehiclesMap = new Map<string, { name: string; makeName: string; slug: string; href: string; count: number }>();
    for (const sp of siblingProds) {
      for (const c of sp.compatibilities) {
        const bare = vehicleModelBareSlug(c.model.name);
        const cur = siblingVehiclesMap.get(c.model.id);
        if (cur) cur.count += 1;
        else
          siblingVehiclesMap.set(c.model.id, {
            name: c.model.name,
            makeName: c.model.make.name,
            slug: bare,
            href: `/category/${encodeURIComponent(category.slug)}/${encodeURIComponent(bare)}`,
            count: 1,
          });
      }
    }

    const page = Math.max(1, query.page ?? 1);
    const pageSize = Math.min(48, Math.max(1, query.pageSize ?? 24));
    const total = products.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const items = products
      .slice((page - 1) * pageSize, page * pageSize)
      .map((p) => this.serializePublicProduct(p as PublicProduct, showPrices));

    return {
      ok: true,
      data: {
        category: { id: category.id, name: category.name, slug: category.slug },
        vehicle: matchedVehicle,
        items,
        total,
        page,
        totalPages,
        siblingVehicles: [...siblingVehiclesMap.values()].sort((a, b) => b.count - a.count),
      },
    };
  }

  /** Dedicated SEO brand page: /brand/:slug (e.g. /brand/ایساکو). */
  async getBrandPage(rawSlug: string, query?: { page?: number; pageSize?: number; inStock?: boolean }) {
    await this.getFlashSaleMapSafe();
    const decoded = decodeURIComponent(rawSlug).replace(/-/g, ' ').trim();
    const [brands, pricingSetting] = await Promise.all([
      this.prisma.brand.findMany({ where: { isActive: true } }),
      this.prisma.setting.findUnique({ where: { key: 'store.pricing' } }),
    ]);
    const brand = brands.find(
      (b) =>
        b.name === decoded ||
        b.name === rawSlug ||
        b.name.replace(/[\s\u200c]+/g, '-') === rawSlug ||
        b.id === rawSlug,
    );
    if (!brand) throw new NotFoundException('برند یافت نشد');

    const showPrices =
      (pricingSetting?.value as { showPrices?: boolean } | null)?.showPrices === true;
    const products = await this.prisma.product.findMany({
      where: {
        status: 'active',
        deletedAt: null,
        inventoryItems: {
          some: {
            isActive: true,
            OR: [{ brandId: brand.id }, { brand: { name: brand.name } }],
            ...(query?.inStock ? { quantity: { gt: 0 } } : {}),
          },
        },
      },
      include: {
        category: true,
        images: { orderBy: { sort: 'asc' } },
        compatibilities: { include: { model: { include: { make: true } }, trim: true } },
        inventoryItems: {
          where: {
            isActive: true,
            OR: [{ brandId: brand.id }, { brand: { name: brand.name } }],
          },
          include: { brand: true },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    const vehiclesMap = new Map<string, { name: string; makeName: string; href: string; count: number }>();
    const categoriesMap = new Map<string, { name: string; slug: string; count: number }>();
    for (const p of products) {
      if (p.category) {
        const c = categoriesMap.get(p.category.slug);
        if (c) c.count += 1;
        else categoriesMap.set(p.category.slug, { name: p.category.name, slug: p.category.slug, count: 1 });
      }
      for (const comp of p.compatibilities) {
        const bare = vehicleModelBareSlug(comp.model.name);
        const cur = vehiclesMap.get(comp.model.id);
        if (cur) cur.count += 1;
        else
          vehiclesMap.set(comp.model.id, {
            name: comp.model.name,
            makeName: comp.model.make.name,
            href: `/vehicle/${encodeURIComponent(bare)}`,
            count: 1,
          });
      }
    }

    const page = Math.max(1, query?.page ?? 1);
    const pageSize = Math.min(48, Math.max(1, query?.pageSize ?? 24));
    const total = products.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const items = products
      .slice((page - 1) * pageSize, page * pageSize)
      .map((p) => this.serializePublicProduct(p as PublicProduct, showPrices));

    return {
      ok: true,
      data: {
        brand: {
          id: brand.id,
          name: brand.name,
          slug: brand.name.replace(/[\s\u200c]+/g, '-'),
        },
        items,
        total,
        page,
        totalPages,
        vehicles: [...vehiclesMap.values()].sort((a, b) => b.count - a.count),
        categories: [...categoriesMap.values()].sort((a, b) => b.count - a.count),
      },
    };
  }

  async sitemap() {
    const [products, categories, vehicles] = await Promise.all([
      this.prisma.product.findMany({
        where: { status: 'active', deletedAt: null },
        select: {
          slug: true,
          updatedAt: true,
          category: { select: { slug: true } },
          compatibilities: {
            select: {
              model: { select: { name: true } },
            },
          },
          inventoryItems: {
            where: { isActive: true },
            select: { brand: { select: { name: true } } },
          },
          images: {
            where: { isPrimary: true },
            take: 1,
            select: { path: true },
          },
        },
      }),
      this.prisma.category.findMany({
        where: { isActive: true },
        select: { slug: true, updatedAt: true },
      }),
      this.prisma.vehicleMake.findMany({
        select: {
          id: true,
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
    type SitemapProductRaw = {
      slug: string;
      updatedAt: Date;
      category?: { slug: string } | null;
      compatibilities?: Array<{ model: { name: string } }>;
      inventoryItems?: Array<{ brand?: { name: string } | null }>;
      images?: Array<{ path: string }>;
    };
    const typedProducts = products as SitemapProductRaw[];
    const catVehicleSeen = new Map<string, { categorySlug: string; vehicleSlug: string; updatedAt: Date }>();
    const brandSeen = new Map<string, { slug: string; updatedAt: Date }>();
    for (const p of typedProducts) {
      if (p.category?.slug) {
        for (const c of p.compatibilities ?? []) {
          const bare = vehicleModelBareSlug(c.model.name);
          const key = `${p.category.slug}::${bare}`;
          if (!catVehicleSeen.has(key) || p.updatedAt > catVehicleSeen.get(key)!.updatedAt) {
            catVehicleSeen.set(key, { categorySlug: p.category.slug, vehicleSlug: bare, updatedAt: p.updatedAt });
          }
        }
      }
      for (const inv of p.inventoryItems ?? []) {
        const name = inv.brand?.name?.trim();
        if (!name) continue;
        const slug = name.replace(/[\s\u200c]+/g, '-');
        if (!brandSeen.has(slug) || p.updatedAt > brandSeen.get(slug)!.updatedAt) {
          brandSeen.set(slug, { slug, updatedAt: p.updatedAt });
        }
      }
    }
    type SitemapMake = {
      id?: string;
      name: string;
      models: Array<{ id: string; name: string; trims?: Array<{ id: string; name: string }> }>;
    };
    const typedVehicles = vehicles as SitemapMake[];
    const vehicleTrims = typedVehicles.flatMap((make) =>
      make.models.flatMap((model) =>
        (model.trims ?? []).map((trim) => ({
          id: trim.id,
          modelId: model.id,
          makeName: make.name,
          modelName: model.name,
          trimName: trim.name,
          slug: vehicleTrimSlug(make.name, model.name, trim.name),
          bareSlug: vehicleTrimSlug('', model.name, trim.name).replace(/^-/, ''),
          name: `${make.name} ${model.name} ${trim.name}`,
        })),
      ),
    );
    const vehicleMakes = typedVehicles.map((make) => ({
      id: make.id ?? make.name,
      name: make.name,
      slug: vehicleMakeSlug(make.name),
    }));
    return {
      ok: true,
      data: {
        products: products.map(
          (product: { slug: string; updatedAt: Date; images?: Array<{ path: string }> }) => ({
            slug: product.slug,
            updatedAt: product.updatedAt,
            images: (product.images ?? []).map((img) => img.path).filter(Boolean),
          }),
        ),
        categories,
        vehicles: typedVehicles.flatMap((make) =>
          make.models.map((model) => ({
            id: model.id,
            slug: vehicleSlug(make.name, model.name),
            bareSlug: vehicleModelBareSlug(model.name),
            makeName: make.name,
            modelName: model.name,
            name: `${make.name} ${model.name}`,
          })),
        ),
        vehicleTrims,
        vehicleMakes,
        categoryVehicles: [...catVehicleSeen.values()],
        brands: [...brandSeen.values()],
      },
    };
  }

  async meta() {
    const rows = await this.prisma.setting.findMany({
      where: {
        key: {
          in: [
            'store.profile',
            'store.trust_video',
            'store.slider',
            'store.vehicle_logos',
            'store.miniapp',
            'store.analytics',
            'store.verification',
            'store.pricing',
            'store.merchant_policies',
            'integrations.telegram',
            'integrations.bale',
          ],
        },
      },
      select: { key: true, value: true },
    });
    const values = Object.fromEntries(
      rows.map((row: { key: string; value: unknown }) => [row.key, row.value]),
    );
    return {
      ok: true,
      data: {
        profile: values['store.profile'] ?? {},
        pricing: {
          showPrices:
            (values['store.pricing'] as { showPrices?: boolean } | undefined)?.showPrices === true,
        },
        merchantPolicies:
          parseStoreMerchantPolicies(values['store.merchant_policies']) ??
          DEFAULT_MERCHANT_POLICIES,
        trustVideo: values['store.trust_video'] ?? null,
        miniapp: parseMiniAppSettings(values['store.miniapp']) ?? DEFAULT_MINI_APP_SETTINGS,
        analytics: parseGoogleTagSettings(values['store.analytics']) ?? null,
        slider: parseStoreSlider(values['store.slider']) ?? { slides: [] },
        vehicleLogos: parseVehicleStoryLogos(values['store.vehicle_logos']) ?? { logos: [] },
        verification: parseSiteVerification(values['store.verification']) ?? {
          google: '',
          bing: '',
        },
        telegram: values['integrations.telegram'] ?? {},
        bale: values['integrations.bale'] ?? {},
      },
    };
  }

  async listFilters() {
    const [categories, vehicles, brands] = await Promise.all([
      this.prisma.category.findMany({
        where: { isActive: true },
        orderBy: { sort: 'asc' },
        select: { id: true, name: true, slug: true, parentId: true },
      }),
      this.prisma.vehicleMake.findMany({
        orderBy: { name: 'asc' },
        select: {
          id: true,
          name: true,
          models: {
            orderBy: { name: 'asc' },
            select: {
              id: true,
              name: true,
              productionFrom: true,
              productionTo: true,
              trims: { orderBy: { name: 'asc' }, select: { id: true, name: true } },
            },
          },
        },
      }),
      this.prisma.brand.findMany({
        where: { isActive: true },
        orderBy: { name: 'asc' },
        select: { id: true, name: true },
      }),
    ]);
    return {
      ok: true,
      data: {
        categories: categories as Array<{ id: string; name: string; slug: string; parentId: string | null }>,
        vehicles,
        brands,
      },
    };
  }
}
