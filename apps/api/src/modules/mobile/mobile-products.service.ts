import { BadRequestException, Injectable } from '@nestjs/common';
import {
  formatPersianNumber,
  normalizeDigits,
  scoreProductMatch,
  tokenizeSearchQuery,
  type ProductSearchFields,
} from '@salimvand/shared';
import { productImageUrl, productThumbUrl } from '../../common/sync/sync-payloads';
import {
  productSearchAndWhere,
  productSearchOrWhere,
  searchTokenAndWhere,
} from '../../common/search/prisma-search';
import { PrismaService } from '../../prisma.service';

/**
 * Android-facing product API: one tokenized, order-independent search over
 * the whole catalog, tuned for phones — compact rows, absolute image URLs,
 * string prices (BigInt-safe) and page-based pagination. See
 * docs/android-product-search-guide.md for the client contract.
 */
export interface MobileProductSearchParams {
  q?: string;
  page?: number;
  pageSize?: number;
  inStock?: boolean;
  categoryId?: string;
  brandId?: string;
  /** Product status filter; defaults to 'active'. Pass any stored status
   * (e.g. 'hidden') to browse the rest of the catalog from the app. */
  status?: string;
  /** Extended filter-dialog parameters (Android). All optional: when none
   * are sent the legacy behavior below is preserved byte-for-byte.
   * `stock`: 'all' | 'low' | 'out' (default 'all'). */
  stock?: string;
  /** Shelf/basket/warehouse location id (UUID) — same scope semantics as
   * `GET /inventory/items?locationId=…` (see `locationScope`). */
  locationId?: string;
  /** Extra tokenized filter applied to `Product.name` only; ANDed with `q`. */
  nameQuery?: string;
  /** Inclusive rial bounds (decimal strings, Persian digits accepted) on
   * the effective price = cheapest active item's salePrice. Prefer
   * `stock=out` over `inStock=false` for out-of-stock browsing. */
  minPrice?: string;
  maxPrice?: string;
  /** 'server' (default) | 'name' | 'stock-desc' | 'stock-asc' |
   * 'price-desc' | 'price-asc'. */
  sort?: string;
}

type MobileStockFilter = 'all' | 'low' | 'out';
type MobileSort = 'server' | 'name' | 'stock-desc' | 'stock-asc' | 'price-desc' | 'price-asc';

const MOBILE_SORTS: MobileSort[] = [
  'server',
  'name',
  'stock-desc',
  'stock-asc',
  'price-desc',
  'price-asc',
];

type ExtendedFilters = {
  stock: MobileStockFilter;
  sort: MobileSort;
  locationId: string | null;
  nameTokens: string[];
  minPrice: bigint | null;
  maxPrice: bigint | null;
};

const SEARCH_CANDIDATE_LIMIT = 2000;
const MAX_PAGE_SIZE = 50;

type LocationRef = {
  id: string;
  code: string;
  name: string;
  type: string;
  parentId: string | null;
};

type MobileProductRow = {
  id: string;
  code: string;
  slug: string;
  name: string;
  description: string | null;
  partNumber: string | null;
  status: string;
  availabilityOverride: string | null;
  wholesalePrice: bigint | null;
  seoKeywords: string[];
  createdAt: Date;
  updatedAt: Date;
  category: { id: string; name: string; slug: string } | null;
  compatibilities: Array<{
    model: { name: string; make: { name: string } };
    trim: { name: string } | null;
  }>;
  images: Array<{ id: string; path: string; alt: string | null; isPrimary: boolean }>;
  inventoryItems: Array<{
    id: string;
    barcode: string;
    quantity: number;
    minStock: number | null;
    salePrice: bigint;
    purchasePrice: bigint;
    priceUpdatedAt: Date | null;
    brandId: string | null;
    brand: { id: string; name: string } | null;
    locationId?: string | null;
    basketId?: string | null;
    location?: LocationRef | null;
    basket?: LocationRef | null;
  }>;
};

/** Lightweight phase-1 row for the extended filter/sort path: everything
 * the scorer and the in-memory aggregates need, without images. */
type MobileCandidateRow = {
  id: string;
  name: string;
  code: string;
  partNumber: string | null;
  description: string | null;
  seoKeywords: string[];
  createdAt: Date;
  category: { name: string } | null;
  compatibilities: MobileProductRow['compatibilities'];
  inventoryItems: Array<{
    barcode: string;
    quantity: number;
    minStock: number | null;
    salePrice: bigint;
    brandId: string | null;
    brand: { id: string; name: string } | null;
  }>;
};

function productSelect() {
  return {
    id: true,
    code: true,
    slug: true,
    name: true,
    description: true,
    partNumber: true,
    status: true,
    availabilityOverride: true,
    wholesalePrice: true,
    seoKeywords: true,
    createdAt: true,
    updatedAt: true,
    category: { select: { id: true, name: true, slug: true } },
    compatibilities: {
      select: {
        model: { select: { name: true, make: { select: { name: true } } } },
        trim: { select: { name: true } },
      },
    },
    images: {
      orderBy: [{ isPrimary: 'desc' as const }, { sort: 'asc' as const }],
      select: { id: true, path: true, alt: true, isPrimary: true },
    },
    inventoryItems: {
      where: { isActive: true },
      select: {
        id: true,
        barcode: true,
        quantity: true,
        minStock: true,
        salePrice: true,
        purchasePrice: true,
        priceUpdatedAt: true,
        brandId: true,
        brand: { select: { id: true, name: true } },
        locationId: true,
        basketId: true,
        location: {
          select: { id: true, code: true, name: true, type: true, parentId: true },
        },
        basket: {
          select: { id: true, code: true, name: true, type: true, parentId: true },
        },
      },
    },
  };
}

function candidateSelect() {
  return {
    id: true,
    name: true,
    code: true,
    partNumber: true,
    description: true,
    seoKeywords: true,
    createdAt: true,
    category: { select: { name: true } },
    compatibilities: {
      select: {
        model: { select: { name: true, make: { select: { name: true } } } },
        trim: { select: { name: true } },
      },
    },
    inventoryItems: {
      where: { isActive: true },
      select: {
        barcode: true,
        quantity: true,
        minStock: true,
        salePrice: true,
        brandId: true,
        brand: { select: { id: true, name: true } },
      },
    },
  };
}

function searchFields(product: {
  name: string;
  code: string;
  partNumber: string | null;
  description: string | null;
  category: { name: string } | null;
  inventoryItems: Array<{ barcode: string; brand: { name: string } | null }>;
  compatibilities: MobileProductRow['compatibilities'];
  seoKeywords: string[];
}): ProductSearchFields {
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
    keywords: product.seoKeywords ?? [],
  };
}

function toPositiveInt(value: number | undefined, fallback: number): number {
  return value != null && Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

/** Rial bound sent as a decimal string (Persian/Arabic digits and thousand
 * separators tolerated); anything else is a client bug worth a clear 400. */
function parsePriceBound(raw: string | undefined, label: string): bigint | null {
  if (raw == null || !String(raw).trim()) return null;
  const cleaned = normalizeDigits(String(raw)).replace(/[,٬\s]/gu, '');
  if (!/^\d+$/.test(cleaned))
    throw new BadRequestException(`پارامتر ${label} باید رشته عددی ریال باشد`);
  return BigInt(cleaned);
}

@Injectable()
export class MobileProductsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Search (or page through) the catalog for the Android app.
   *
   * `q` is tokenized and order-independent — «دستگیره سقف سمند» and
   * «سمند سقف دستگیره» return the same set — with Persian/Arabic/digit
   * normalization, synonym and typo tolerance, and relevance ranking
   * (exact code/barcode first). Without `q` this is a newest-first listing
   * with the same filters and pagination.
   *
   * With any extended filter-dialog parameter (`stock`, `locationId`,
   * `nameQuery`, `minPrice`/`maxPrice`, explicit `sort`) the request is
   * ANDed together and answered by `searchProductsExtended`; with none of
   * them the legacy path below runs unchanged.
   */
  async searchProducts(params: MobileProductSearchParams) {
    const rawQ = params.q ?? '';
    if (rawQ.trim().length > 100) throw new BadRequestException('عبارت جست‌وجو بیش از حد مجاز است');
    const tokens = tokenizeSearchQuery(rawQ);
    const page = toPositiveInt(params.page, 1);
    const pageSize = Math.min(MAX_PAGE_SIZE, toPositiveInt(params.pageSize, 24));
    const meta = { page, pageSize, q: rawQ.trim(), tokens };
    // Punctuation-only queries have no tokens to match — answer empty
    // instead of silently listing the catalog.
    if (rawQ.trim() && tokens.length === 0)
      return { ok: true, data: [], meta: { ...meta, total: 0, totalPages: 0 } };

    const filters = this.parseExtendedFilters(params);
    const extended =
      filters.stock !== 'all' ||
      filters.sort !== 'server' ||
      filters.locationId != null ||
      filters.nameTokens.length > 0 ||
      filters.minPrice != null ||
      filters.maxPrice != null;
    if (extended)
      return this.searchProductsExtended(params, tokens, page, pageSize, meta, filters);
    return this.searchProductsDefault(params, tokens, page, pageSize, meta);
  }

  /** Validate the filter-dialog parameters. Unknown enum values and
   * malformed/inverted price bounds are 400s with a readable message —
   * older clients never send these, so this cannot break them. */
  private parseExtendedFilters(params: MobileProductSearchParams): ExtendedFilters {
    const stockRaw = (params.stock ?? '').trim() || 'all';
    if (stockRaw !== 'all' && stockRaw !== 'low' && stockRaw !== 'out')
      throw new BadRequestException('پارامتر stock نامعتبر است؛ مقادیر مجاز: all, low, out');
    const sortRaw = (params.sort ?? '').trim() || 'server';
    if (!MOBILE_SORTS.includes(sortRaw as MobileSort))
      throw new BadRequestException(
        'پارامتر sort نامعتبر است؛ مقادیر مجاز: server, name, stock-desc, stock-asc, price-desc, price-asc',
      );
    const rawNameQuery = params.nameQuery ?? '';
    if (rawNameQuery.trim().length > 100)
      throw new BadRequestException('عبارت جست‌وجو بیش از حد مجاز است');
    const minPrice = parsePriceBound(params.minPrice, 'minPrice');
    const maxPrice = parsePriceBound(params.maxPrice, 'maxPrice');
    if (minPrice != null && maxPrice != null && minPrice > maxPrice)
      throw new BadRequestException('minPrice نمی‌تواند از maxPrice بزرگ‌تر باشد');
    return {
      stock: stockRaw as MobileStockFilter,
      sort: sortRaw as MobileSort,
      locationId: params.locationId?.trim() || null,
      nameTokens: tokenizeSearchQuery(rawNameQuery),
      minPrice,
      maxPrice,
    };
  }

  /** Legacy path (no extended parameters): DB-paginated listing without
   * `q`, relevance-ranked candidates (capped) with `q`. Behavior — query
   * shapes included — is identical to the pre-filter-dialog version. */
  private async searchProductsDefault(
    params: MobileProductSearchParams,
    tokens: string[],
    page: number,
    pageSize: number,
    meta: { page: number; pageSize: number; q: string; tokens: string[] },
  ) {
    const baseWhere = {
      deletedAt: null,
      status: params.status?.trim() || 'active',
      ...(params.categoryId ? { categoryId: params.categoryId } : {}),
      ...(params.inStock || params.brandId
        ? {
            inventoryItems: {
              some: {
                ...(params.inStock ? { quantity: { gt: 0 } } : {}),
                ...(params.brandId ? { brandId: params.brandId } : {}),
                isActive: true,
              },
            },
          }
        : {}),
    };
    const where = {
      ...baseWhere,
      ...(tokens.length ? { AND: productSearchAndWhere(tokens) } : {}),
    } as never;

    const searching = tokens.length > 0;
    const [rows, total] = searching
      ? await Promise.all([
          this.prisma.product.findMany({
            where,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: SEARCH_CANDIDATE_LIMIT,
            select: productSelect(),
          }),
          this.prisma.product.count({ where }),
        ])
      : await Promise.all([
          this.prisma.product.findMany({
            where,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            skip: (page - 1) * pageSize,
            take: pageSize,
            select: productSelect(),
          }),
          this.prisma.product.count({ where }),
        ]);

    const products = rows as unknown as MobileProductRow[];
    let effectiveTotal = total;
    let ranked: Array<{ product: MobileProductRow; score: number }> | null = null;
    if (searching) {
      ranked = this.rankCandidates(products, tokens);
      // No literal hit for the whole token set (e.g. a one-letter typo):
      // widen to ANY-token candidates and let the scorer decide. Only
      // fires on an empty strict result, keeping the normal path precise.
      if (total === 0 && tokens.length > 1) {
        const broader = await this.prisma.product.findMany({
          where: { ...baseWhere, OR: productSearchOrWhere(tokens) } as never,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: SEARCH_CANDIDATE_LIMIT,
          select: productSelect(),
        });
        ranked = this.rankCandidates(broader as unknown as MobileProductRow[], tokens);
        effectiveTotal = ranked.length;
      }
    }
    const data = ranked
      ? ranked
          .slice((page - 1) * pageSize, page * pageSize)
          .map((entry) => this.toMobileProduct(entry.product, entry.score))
      : products.map((product) => this.toMobileProduct(product));

    return {
      ok: true,
      data,
      meta: { ...meta, total: effectiveTotal, totalPages: Math.ceil(effectiveTotal / pageSize) },
    };
  }

  /**
   * Extended filter-dialog path. Everything that can be pushed down is
   * (status/category/brand/location scope/stock=out/q tokens/name tokens);
   * aggregates that Prisma cannot express (low-stock field comparison,
   * effective-price bounds, explicit sorts) run over ALL matching
   * lightweight candidates — deliberately uncapped, so `total` and the
   * global order stay exact on page 2+ for large catalogs. Full rows
   * (with images) are fetched only for the requested page.
   *
   * All aggregates consider active inventory items only (the candidate
   * select already restricts to `isActive: true`), mirroring
   * `availability()` below: `low` = some active item with
   * `0 < quantity <= minStock` (minStock set); `out` (pushed as `none`)
   * = no active item with quantity > 0. Note `inStock=false` is NOT
   * `stock=out` — the legacy flag only ever adds a positive-stock filter.
   */
  private async searchProductsExtended(
    params: MobileProductSearchParams,
    tokens: string[],
    page: number,
    pageSize: number,
    meta: { page: number; pageSize: number; q: string; tokens: string[] },
    filters: ExtendedFilters,
  ) {
    const itemAnd: Array<Record<string, unknown>> = [];
    if (params.brandId) itemAnd.push({ brandId: params.brandId });
    if (params.inStock) itemAnd.push({ quantity: { gt: 0 } });
    if (filters.locationId) itemAnd.push(await this.locationScope(filters.locationId));
    const inventoryItems: Record<string, unknown> = {};
    if (itemAnd.length) inventoryItems.some = { isActive: true, AND: itemAnd };
    if (filters.stock === 'out')
      inventoryItems.none = { isActive: true, quantity: { gt: 0 } };

    const baseWhere: Record<string, unknown> = {
      deletedAt: null,
      status: params.status?.trim() || 'active',
      ...(params.categoryId ? { categoryId: params.categoryId } : {}),
      ...(Object.keys(inventoryItems).length ? { inventoryItems } : {}),
    };
    // nameQuery: every token must hit the product NAME (same variants —
    // Persian digits, synonyms — as the main search), ANDed with `q`.
    const nameConds = searchTokenAndWhere(filters.nameTokens, (variant) => [
      { name: { contains: variant, mode: 'insensitive' as const } },
    ]);
    const strictWhere = {
      ...baseWhere,
      ...(tokens.length || nameConds.length
        ? { AND: [...(tokens.length ? productSearchAndWhere(tokens) : []), ...nameConds] }
        : {}),
    } as never;

    let candidates = (await this.prisma.product.findMany({
      where: strictWhere,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: candidateSelect(),
    })) as unknown as MobileCandidateRow[];
    // Same typo fallback as the legacy path: strict set empty -> widen the
    // `q` part to ANY-token (name/filter conditions stay ANDed) and let
    // the scorer decide below.
    if (candidates.length === 0 && tokens.length > 1) {
      candidates = (await this.prisma.product.findMany({
        where: {
          ...baseWhere,
          ...(nameConds.length ? { AND: nameConds } : {}),
          OR: productSearchOrWhere(tokens),
        } as never,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: candidateSelect(),
      })) as unknown as MobileCandidateRow[];
    }

    type Entry = {
      candidate: MobileCandidateRow;
      score: number;
      totalQuantity: number;
      effectivePrice: bigint | null;
      isLow: boolean;
    };
    const entries: Entry[] = candidates.map((candidate) => {
      const items = candidate.inventoryItems;
      return {
        candidate,
        score: tokens.length ? scoreProductMatch(tokens, searchFields(candidate)) : 0,
        totalQuantity: items.reduce((sum, item) => sum + item.quantity, 0),
        effectivePrice: items.length
          ? items.map((item) => item.salePrice).reduce((min, v) => (v < min ? v : min))
          : null,
        isLow: items.some(
          (item) => item.quantity > 0 && item.minStock != null && item.quantity <= item.minStock,
        ),
      };
    });
    const filtered = entries.filter(
      (entry) =>
        (!tokens.length || entry.score > 0) &&
        (filters.stock !== 'low' || entry.isLow) &&
        (filters.minPrice == null ||
          (entry.effectivePrice != null && entry.effectivePrice >= filters.minPrice)) &&
        (filters.maxPrice == null ||
          (entry.effectivePrice != null && entry.effectivePrice <= filters.maxPrice)),
    );

    const collator = new Intl.Collator('fa');
    const byName = (a: Entry, b: Entry) =>
      collator.compare(a.candidate.name, b.candidate.name);
    const byIdAsc = (a: Entry, b: Entry) =>
      a.candidate.id < b.candidate.id ? -1 : a.candidate.id > b.candidate.id ? 1 : 0;
    const byScore = (a: Entry, b: Entry) => b.score - a.score;
    const byRecency = (a: Entry, b: Entry) => {
      const byDate =
        new Date(b.candidate.createdAt).getTime() - new Date(a.candidate.createdAt).getTime();
      return byDate !== 0 ? byDate : a.candidate.id < b.candidate.id ? 1 : -1;
    };
    // Relevance only ever breaks ties behind an explicit primary sort.
    const tieBreak = (a: Entry, b: Entry) =>
      (tokens.length ? byScore(a, b) : 0) || byName(a, b) || byIdAsc(a, b);
    const byPrice = (dir: 1 | -1) => (a: Entry, b: Entry) => {
      // Priceless products stay last in BOTH directions.
      if (a.effectivePrice == null && b.effectivePrice == null) return tieBreak(a, b);
      if (a.effectivePrice == null) return 1;
      if (b.effectivePrice == null) return -1;
      if (a.effectivePrice !== b.effectivePrice)
        return dir * (a.effectivePrice < b.effectivePrice ? -1 : 1);
      return tieBreak(a, b);
    };
    const comparators: Record<MobileSort, (a: Entry, b: Entry) => number> = {
      server: tokens.length ? (a, b) => byScore(a, b) || byRecency(a, b) : byRecency,
      name: (a, b) => byName(a, b) || (tokens.length ? byScore(a, b) : 0) || byIdAsc(a, b),
      'stock-desc': (a, b) => b.totalQuantity - a.totalQuantity || tieBreak(a, b),
      'stock-asc': (a, b) => a.totalQuantity - b.totalQuantity || tieBreak(a, b),
      'price-desc': byPrice(-1),
      'price-asc': byPrice(1),
    };
    filtered.sort(comparators[filters.sort]);

    const total = filtered.length;
    const pageEntries = filtered.slice((page - 1) * pageSize, page * pageSize);
    const pageIds = pageEntries.map((entry) => entry.candidate.id);
    const rows =
      pageIds.length > 0
        ? ((await this.prisma.product.findMany({
            where: { id: { in: pageIds } },
            select: productSelect(),
          })) as unknown as MobileProductRow[])
        : [];
    const byId = new Map(rows.map((row) => [row.id, row]));
    const scoreById = new Map(pageEntries.map((entry) => [entry.candidate.id, entry.score]));
    const data = pageIds.flatMap((id) => {
      const row = byId.get(id);
      return row ? [this.toMobileProduct(row, tokens.length ? scoreById.get(id) : undefined)] : [];
    });

    return {
      ok: true,
      data,
      meta: { ...meta, total, totalPages: Math.ceil(total / pageSize) },
    };
  }

  /** Same scope semantics as `InventoryService.locationScope`
   * (`GET /inventory/items?locationId=…`): a shelf covers its own items
   * plus items in its baskets; a basket covers only its items; a
   * warehouse covers every shelf/basket under it. Unknown ids fall back
   * to a direct shelf match (empty result, like the panel). */
  private async locationScope(locationId: string): Promise<Record<string, unknown>> {
    const location = await this.prisma.location.findUnique({ where: { id: locationId } });
    if (!location) return { locationId };
    if (location.type === 'basket') return { basketId: location.id };
    if (location.type === 'warehouse')
      return {
        OR: [
          { location: { parentId: location.id } },
          { basket: { parent: { parentId: location.id } } },
        ],
      };
    return {
      OR: [{ locationId: location.id }, { basket: { parentId: location.id } }],
    };
  }

  /**
   * Scanner lookup: the product behind one barcode (any digit script).
   * Returns `data: null` with HTTP 200 when nothing carries that barcode so
   * the app can show its own "not found" state without an error branch.
   */
  async productByBarcode(barcode: string) {
    const raw = barcode.trim();
    if (!raw) return { ok: true, data: null };
    const variants = [...new Set([raw, normalizeDigits(raw), formatPersianNumber(raw)])];
    const item = await this.prisma.inventoryItem.findFirst({
      where: { isActive: true, barcode: { in: variants } },
      select: { id: true, productId: true },
    });
    if (!item) return { ok: true, data: null };
    const product = await this.prisma.product.findFirst({
      where: { id: item.productId, deletedAt: null },
      select: productSelect(),
    });
    return {
      ok: true,
      data: product ? this.toMobileProduct(product as unknown as MobileProductRow) : null,
    };
  }

  /** Best matches first; creation order (newest first) breaks ties. */
  private rankCandidates(products: MobileProductRow[], tokens: string[]) {
    return products
      .map((product) => ({
        product,
        score: scoreProductMatch(tokens, searchFields(product)),
      }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        const byDate =
          new Date(b.product.createdAt).getTime() - new Date(a.product.createdAt).getTime();
        return byDate !== 0 ? byDate : a.product.id < b.product.id ? 1 : -1;
      });
  }

  /** Phone-shaped product row: stock totals, deduped brands, string prices
   * and absolute image URLs ready for an image loader. */
  private toMobileProduct(product: MobileProductRow, score?: number) {
    const items = product.inventoryItems;
    const brandsById = new Map<string, { id: string; name: string }>();
    for (const item of items) {
      if (item.brand) brandsById.set(item.brand.id, item.brand);
    }
    const salePrices = items.map((item) => item.salePrice);
    const latestPriceChange = items.reduce<Date | null>((latest, item) => {
      if (!item.priceUpdatedAt) return latest;
      const at = new Date(item.priceUpdatedAt);
      return latest && latest >= at ? latest : at;
    }, null);
    return {
      id: product.id,
      code: product.code,
      slug: product.slug,
      name: product.name,
      partNumber: product.partNumber,
      status: product.status,
      category: product.category,
      brands: [...brandsById.values()],
      compatibilities: product.compatibilities,
      totalQuantity: items.reduce((sum, item) => sum + item.quantity, 0),
      availability: this.availability(items, product.availabilityOverride),
      // Money travels as decimal strings: Prisma BigInt columns would lose
      // precision as JSON numbers on the client.
      price: salePrices.length
        ? salePrices.reduce((min, v) => (v < min ? v : min)).toString()
        : null,
      wholesalePrice: product.wholesalePrice != null ? product.wholesalePrice.toString() : null,
      priceUpdatedAt: latestPriceChange ? latestPriceChange.toISOString() : null,
      items: items.map((item) => ({
        id: item.id,
        barcode: item.barcode,
        quantity: item.quantity,
        minStock: item.minStock,
        salePrice: item.salePrice.toString(),
        purchasePrice: item.purchasePrice.toString(),
        brandId: item.brandId,
        brand: item.brand,
        // Shelf/basket placement (nullable): lets the app show where the
        // part lives without a separate bootstrap fetch.
        locationId: item.locationId ?? null,
        basketId: item.basketId ?? null,
        location: item.location ?? null,
        basket: item.basket ?? null,
      })),
      images: product.images.map((image) => ({
        id: image.id,
        path: image.path,
        alt: image.alt,
        isPrimary: image.isPrimary,
        imageUrl: productImageUrl(image.path),
        thumbUrl: productThumbUrl(image.path),
      })),
      updatedAt: new Date(product.updatedAt).toISOString(),
      ...(score != null ? { score } : {}),
    };
  }

  private availability(items: MobileProductRow['inventoryItems'], override: string | null): string {
    if (override === 'coming_soon' || override === 'discontinued') return override;
    if (
      items.some(
        (item) => item.quantity > 0 && item.minStock != null && item.quantity <= item.minStock,
      )
    )
      return 'low_stock';
    return items.some((item) => item.quantity > 0) ? 'in_stock' : 'out_of_stock';
  }
}
